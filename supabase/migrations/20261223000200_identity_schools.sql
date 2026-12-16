-- EVO-098 · Écoles (Identités). Additif et compatible avec la version précédente d'Identités pendant le déploiement
-- (tables neuves, colonnes facultatives ; la liste des droits s'élargit seulement, l'ancien service n'écrit jamais
-- « schools.manage »).
-- - identity.schools : une école, son professeur principal (principal_id), son statut (active ou suspended, par
--   l'administration), son code d'invitation (8 caractères sans 0, O, 1 ni I ; null quand le code est désactivé ou
--   l'école supprimée) et ses réglages (learner_approval : any_teacher ou principal ; code_enabled, wall_enabled,
--   peer_messages, ranking_enabled, listed) et sa couleur principale (color, clé d'une palette fixe : sapin par
--   défaut, marine, petrole, violet, bordeaux, framboise, terracotta, ardoise ; l'interface remplace son vert par elle
--   pour les membres de l'école) et son logo (logo_url : adresse publique, même règle que la photo d'un profil ;
--   null par défaut, montré aux membres à côté du logo de LinguaCap). Le nom (3 à 80 caractères) est unique, sans
--   tenir compte de la casse,
--   parmi les écoles non supprimées. Une école supprimée par l'administration (ou faute de professeur pour reprendre
--   le rôle de principal) garde sa ligne (deleted_at), sans code ni membre.
-- - identity.school_members : adhésion d'un profil (principal, teacher ou learner), en attente (demande, avec son
--   message de 300 caractères au plus) ou active. Un profil a au plus une adhésion active ou en attente ; une école a
--   un seul principal. Une adhésion close (refus, retrait, départ, école supprimée, compte effacé) est effacée : son
--   histoire est portée par les événements identity.school_* (auteur compris).
-- - identity.signup_requests.school_intent : intention d'école de l'inscription ({ action: create, name,
--   description } ; { action: join, schoolId } ; { action: code, code, schoolId }), vérifiée à la demande et appliquée
--   à l'ouverture du compte ; son issue y est notée (outcome applied ou abandoned, reason).
-- - identity.invitations.school_id : école dans laquelle l'élève invité par un professeur de l'école entre à
--   l'activation (référent : l'inviteur).
-- - droit « schools.manage » (gérer les écoles) : supra et chef administrateur par défaut ; un administrateur ne l'a
--   que si l'un d'eux le lui donne (écart gardé dans identity.account_rights).
-- - temps réel (genre « school ») : toute adhésion ou école changée le signale aux membres de l'école, aux comptes
--   concernés et à l'administration.
-- Sort à l'effacement d'un compte : identity.school_members de la personne effacée (E) ; s'il était principal, le
-- rôle passe au professeur actif le plus ancien, sinon l'école est supprimée (description vidée, élèves détachés).
-- identity.schools gardée (G : nom, réglages, couleur et logo appartiennent à l'école, pas à une personne ;
-- principal_id, created_by, suspended_by et deleted_by sont des identifiants seulement). school_intent effacé avec la demande d'inscription (E), school_id de l'invitation avec
-- l'invitation (E).
-- Droits de lingua_identity aussi dans infra/pilot/db-grants.sql (la recette crée les rôles après les migrations).

create table identity.schools (
    id uuid primary key default gen_random_uuid(),
    name text not null constraint schools_name_check check (char_length(name) between 3 and 80),
    description text not null default '' constraint schools_description_check check (char_length(description) <= 1000),
    principal_id uuid references identity.profiles (id),
    status text not null default 'active' constraint schools_status_check check (status in ('active', 'suspended')),
    invite_code text constraint schools_invite_code_check
        check (invite_code is null or invite_code ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$'),
    learner_approval text not null default 'any_teacher'
        constraint schools_learner_approval_check check (learner_approval in ('any_teacher', 'principal')),
    code_enabled boolean not null default true,
    wall_enabled boolean not null default true,
    peer_messages boolean not null default true,
    ranking_enabled boolean not null default true,
    listed boolean not null default true,
    color text not null default 'sapin' constraint schools_color_check
        check (color in ('sapin', 'marine', 'petrole', 'violet', 'bordeaux', 'framboise', 'terracotta', 'ardoise')),
    logo_url text constraint schools_logo_url_check
        check (logo_url is null or char_length(logo_url) <= 2048 and (logo_url ~ '^https://[^\s]+$'
               or logo_url ~ '^http://(127\.0\.0\.1|localhost)(:[0-9]{1,5})?/[^\s]*$')),
    suspended_at timestamptz,
    suspended_by uuid references identity.profiles (id),
    suspension_reason text not null default '' constraint schools_suspension_reason_check
        check (char_length(suspension_reason) <= 500),
    deleted_at timestamptz,
    deleted_by uuid references identity.profiles (id),
    deletion_reason text not null default '' constraint schools_deletion_reason_check
        check (char_length(deletion_reason) <= 500),
    created_by uuid references identity.profiles (id),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint schools_code_check check (code_enabled and deleted_at is null or invite_code is null),
    constraint schools_principal_check check (deleted_at is not null or principal_id is not null)
);
create unique index schools_name_idx on identity.schools (lower(name)) where deleted_at is null;
create unique index schools_invite_code_idx on identity.schools (invite_code) where invite_code is not null;
create index schools_principal_idx on identity.schools (principal_id) where deleted_at is null;
revoke all on identity.schools from public, anon, authenticated;

create table identity.school_members (
    school_id uuid not null references identity.schools (id),
    profile_id uuid not null references identity.profiles (id),
    role text not null constraint school_members_role_check check (role in ('principal', 'teacher', 'learner')),
    status text not null constraint school_members_status_check check (status in ('pending', 'active')),
    requested_at timestamptz,
    joined_at timestamptz,
    decided_by uuid references identity.profiles (id),
    message text not null default '' constraint school_members_message_check check (char_length(message) <= 300),
    primary key (school_id, profile_id),
    constraint school_members_principal_check check (role <> 'principal' or status = 'active'),
    constraint school_members_joined_check check (status <> 'active' or joined_at is not null)
);
-- Une seule adhésion active ou en attente par profil ; un seul principal par école.
create unique index school_members_profile_idx on identity.school_members (profile_id) where status in ('pending', 'active');
create unique index school_members_principal_idx on identity.school_members (school_id) where role = 'principal';
create index school_members_school_idx on identity.school_members (school_id, status, role);
revoke all on identity.school_members from public, anon, authenticated;

alter table identity.signup_requests
    add column school_intent jsonb
        constraint signup_requests_school_intent_check check (school_intent is null or jsonb_typeof(school_intent) = 'object');

alter table identity.invitations add column school_id uuid references identity.schools (id);

alter table identity.account_rights drop constraint account_rights_right_name_check,
    add constraint account_rights_right_name_check check (right_name in (
        'invite', 'invite.revoke', 'accounts.edit', 'accounts.role', 'accounts.disable', 'accounts.delete',
        'signups.decide', 'admins.appoint', 'admins.disable', 'admins.delete', 'rights.manage', 'ads.manage',
        'signups.open', 'signups.immediate', 'schools.manage'));

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_identity') then
        grant select, insert, update on identity.schools to lingua_identity;
        grant select, insert, update, delete on identity.school_members to lingua_identity;
    end if;
end $$;

-- Temps réel (genre « school ») : membres de l'école concernée, comptes dont l'adhésion change et administration.
-- tg_argv[0] : écoles concernées ; tg_argv[1] : comptes concernés (requêtes sur la table de transition « changed »).
create function lingua_realtime.school_changed() returns trigger
    language plpgsql
    security definer
    set search_path = ''
as $$
declare
    schools uuid[];
    people uuid[];
    members uuid[];
begin
    execute tg_argv[0] into schools;
    execute tg_argv[1] into people;
    select coalesce(array_agg(distinct m.profile_id), '{}') into members
    from identity.school_members m where m.school_id = any(coalesce(schools, '{}'));
    perform lingua_realtime.publish(lingua_realtime.admins() || coalesce(people, '{}') || members, 'school');
    return null;
exception when others then
    return null;
end;
$$;
revoke all on function lingua_realtime.school_changed() from public, anon, authenticated;
select lingua_realtime.watch('identity.school_members', 'school_changed',
    array['select array_agg(distinct school_id) from changed', 'select array_agg(distinct profile_id) from changed']);
select lingua_realtime.watch('identity.schools', 'school_changed',
    array['select array_agg(distinct id) from changed', 'select array_agg(distinct principal_id) from changed']);
