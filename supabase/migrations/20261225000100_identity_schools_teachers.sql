-- EVO-103 à EVO-106 · Écoles, vague 2 (décisions du 16/12/2026) : élèves rattachés à l'école de leur professeur,
-- invitations de professeurs par le principal, annuaire et écoles, avis et rappels.
--
-- - Règle (EVO-103) : à tout instant, un élève non effacé dont le référent (identity.profiles.teacher_id) est membre
--   actif d'une école non supprimée est membre actif (rôle learner) de cette école. Le service la tient à chaque
--   écriture du référent et à l'arrivée d'un professeur ; la fin de l'accompagnement fait sortir l'élève de l'école.
--   Rattrapage ci-dessous : les élèves des professeurs déjà membres d'une école y entrent, avec les mêmes événements
--   que le service (Suivi projette les écoles à partir des événements d'Identités) :
--     identity.school_request_cancelled { reason: joined_with_teacher } pour une demande en attente vers une autre
--     école, identity.school_member_left { reason: referent_changed } pour une adhésion à une autre école,
--     identity.school_member_joined { via: teacher, teacherId, schoolName } pour chaque élève, puis
--     identity.school_learners_attached { teacherId, count, principalId, schoolName } par professeur (avis groupés).
--   Sans auteur (by null, actor_id null : traitement), comme un traitement planifié.
-- - identity.school_teacher_invitations (EVO-104) : invitation d'un professeur par le principal, par adresse e-mail.
--   kind new_account : adresse inconnue, compte professeur ouvert par l'invitation d'activation liée (invitation_id,
--   identity.invitations de rôle teacher avec school_id), directement membre actif de l'école ; existing_teacher :
--   professeur inscrit sans école (teacher_id), qui accepte ou refuse dans l'application. status pending, accepted,
--   declined, cancelled ou expired (14 jours) ; reminders : rappels envoyés au professeur (J+3 et J+7 après le dernier
--   envoi). Une invitation en attente au plus par école et par adresse ; 20 invitations par jour et par école (service).
--   Invitations closes purgées à 90 jours par le traitement quotidien.
-- - identity.teacher_profiles.directory_listed (EVO-105) : le professeur se retire de l'annuaire (faux) ; vrai par
--   défaut.
-- - identity.schools.requests_reminded_at (EVO-106) : dernier rappel au principal des demandes d'adhésion en attente
--   depuis 3 jours (une fois par jour au plus).
--
-- Sort à l'effacement d'un compte (EVO-049, contracts/README.md) : school_teacher_invitations E pour le professeur
-- invité (teacher_id, ou son adresse) ; invited_by et decided_by A (vidés, l'invitation reste à l'école) ; invitation_id
-- remis à null quand l'invitation d'activation est effacée. directory_listed et requests_reminded_at : G (réglages sans
-- donnée personnelle).
-- Additive : colonnes avec valeur par défaut, nouvelle table ; l'ancien service Identités ne les lit pas. Droits de
-- lingua_identity aussi dans infra/pilot/db-grants.sql (la recette crée les rôles après les migrations).

alter table identity.teacher_profiles add column directory_listed boolean not null default true;

alter table identity.schools add column requests_reminded_at timestamptz;

create table identity.school_teacher_invitations (
    id uuid primary key default gen_random_uuid(),
    school_id uuid not null references identity.schools (id),
    email text not null constraint school_teacher_invitations_email_check check (char_length(email) between 3 and 254),
    display_name text not null
        constraint school_teacher_invitations_display_name_check check (char_length(display_name) between 1 and 140),
    kind text not null constraint school_teacher_invitations_kind_check check (kind in ('new_account', 'existing_teacher')),
    status text not null default 'pending' constraint school_teacher_invitations_status_check
        check (status in ('pending', 'accepted', 'declined', 'cancelled', 'expired')),
    teacher_id uuid references identity.profiles (id),
    invitation_id uuid references identity.invitations (id) on delete set null,
    invited_by uuid references identity.profiles (id),
    invited_at timestamptz not null default now(),
    expires_at timestamptz not null,
    last_sent_at timestamptz,
    send_count integer not null default 0 constraint school_teacher_invitations_send_count_check check (send_count >= 0),
    reminders smallint not null default 0 constraint school_teacher_invitations_reminders_check check (reminders between 0 and 2),
    decided_at timestamptz,
    decided_by uuid references identity.profiles (id),
    constraint school_teacher_invitations_decided_check check (status = 'pending' or decided_at is not null),
    constraint school_teacher_invitations_teacher_check check (kind = 'new_account' or teacher_id is not null
        or status <> 'pending')
);
create unique index school_teacher_invitations_pending_idx on identity.school_teacher_invitations (school_id, lower(email))
    where status = 'pending';
create index school_teacher_invitations_school_idx on identity.school_teacher_invitations (school_id, invited_at desc);
create index school_teacher_invitations_teacher_idx on identity.school_teacher_invitations (teacher_id)
    where teacher_id is not null;
create index school_teacher_invitations_invitation_idx on identity.school_teacher_invitations (invitation_id)
    where invitation_id is not null;
create index school_teacher_invitations_pending_due_idx on identity.school_teacher_invitations (expires_at)
    where status = 'pending';
revoke all on identity.school_teacher_invitations from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_identity') then
        grant select, insert, update, delete on identity.school_teacher_invitations to lingua_identity;
    end if;
end $$;

-- Rattrapage (EVO-103) : élèves des professeurs déjà membres actifs d'une école non supprimée.
do $$
declare
    pair record;
    pupil record;
    previous record;
    joined integer;
begin
    for pair in
        select m.school_id, m.profile_id as teacher_id, s.name, s.principal_id
        from identity.school_members m
        join identity.schools s on s.id = m.school_id
        where m.status = 'active' and m.role in ('principal', 'teacher') and s.deleted_at is null
        order by m.school_id, m.profile_id
    loop
        joined := 0;
        for pupil in
            select p.id from identity.profiles p
            where p.teacher_id = pair.teacher_id and p.role = 'learner' and p.status <> 'erased'
              and not exists (select 1 from identity.school_members a
                              where a.profile_id = p.id and a.school_id = pair.school_id and a.status = 'active')
            order by p.id
        loop
            for previous in
                select m.school_id, m.status, m.role from identity.school_members m where m.profile_id = pupil.id
            loop
                delete from identity.school_members where school_id = previous.school_id and profile_id = pupil.id;
                if previous.school_id = pair.school_id then
                    -- Demande en attente auprès de la même école : convertie en adhésion ci-dessous.
                    null;
                elsif previous.status = 'pending' then
                    insert into identity.outbox_events (id, type, subject_kind, subject_id, learner_id, data)
                    values (gen_random_uuid(), 'identity.school_request_cancelled', 'school', previous.school_id::text,
                            pupil.id, jsonb_build_object('schoolId', previous.school_id, 'by', null, 'memberId', pupil.id,
                                                         'reason', 'joined_with_teacher'));
                else
                    insert into identity.outbox_events (id, type, subject_kind, subject_id, learner_id, data)
                    values (gen_random_uuid(), 'identity.school_member_left', 'school', previous.school_id::text,
                            pupil.id, jsonb_build_object('schoolId', previous.school_id, 'by', null, 'memberId', pupil.id,
                                                         'role', previous.role, 'reason', 'referent_changed'));
                end if;
            end loop;
            insert into identity.school_members (school_id, profile_id, role, status, joined_at, decided_by)
            values (pair.school_id, pupil.id, 'learner', 'active', now(), pair.teacher_id);
            insert into identity.outbox_events (id, type, subject_kind, subject_id, learner_id, data)
            values (gen_random_uuid(), 'identity.school_member_joined', 'school', pair.school_id::text, pupil.id,
                    jsonb_build_object('schoolId', pair.school_id, 'by', null, 'memberId', pupil.id, 'role', 'learner',
                                       'via', 'teacher', 'teacherId', pair.teacher_id, 'schoolName', pair.name));
            joined := joined + 1;
        end loop;
        if joined > 0 then
            insert into identity.outbox_events (id, type, subject_kind, subject_id, learner_id, data)
            values (gen_random_uuid(), 'identity.school_learners_attached', 'school', pair.school_id::text, null,
                    jsonb_build_object('schoolId', pair.school_id, 'by', null, 'teacherId', pair.teacher_id,
                                       'count', joined, 'principalId', pair.principal_id, 'schoolName', pair.name));
        end if;
    end loop;
end $$;
