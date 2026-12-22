-- EVO-137 · Rencontres en ligne prof-élève (Apprentissage). Additif : aucune table existante ne perd de donnée.
-- Après le contrat, le professeur référent et l'élève fixent une première rencontre (facultative) puis une fréquence
-- (chaque semaine, toutes les deux semaines, toutes les quatre semaines) ; l'un propose, l'autre accepte ou propose
-- autre chose. La visio passe par un lien que le professeur colle (Google Meet, Zoom, Microsoft Teams, Whereby, Jitsi,
-- Webex) : LinguaKlar ne l'ouvre que dans un nouvel onglet, rien n'est intégré ni appelé chez ces services. Heures de
-- Paris, comme le reste du planning. Rappels (veille et 15 minutes avant) : événements learning.meeting_reminder émis par
-- la route interne de Suivi (POST /v1/internal/learning/meetings/remind-due), transformés en avis par Suivi.
-- Droits : lingua_learning lit, crée, met à jour et efface ces tables (aussi dans infra/pilot/db-grants.sql : la recette
-- crée les rôles après les migrations). Élèves de moins de 15 ans : aucune règle particulière (décision du 22/12/2026).

-- Série de rencontres d'un élève avec son professeur référent : une seule en vigueur par élève (non arrêtée).
-- status : proposed (première proposition en attente), active, paused (suspendue), stopped (arrêtée : par l'un ou
-- l'autre, retrait de la première proposition, fin de l'accompagnement ou changement de professeur, effacement d'un
-- compte). Termes en vigueur : frequency (once, weekly, biweekly, monthly = toutes les quatre semaines), weekday (1 =
-- lundi … 7 = dimanche) et local_time (heure de Paris) des rencontres régulières, duration_minutes (30, 45 ou 60),
-- first_at (première rencontre), link (lien de visio de la série, donné par le professeur). next_sequence et next_date :
-- prochaine rencontre régulière à créer (créées huit semaines à l'avance). proposal : termes proposés en attente de
-- l'autre partie (proposed_by, proposer_id, proposed_at, proposal_note de 500 caractères au plus).
-- Sort à l'effacement d'un compte : E pour l'élève (séries et rencontres effacées) ; A pour le professeur (série
-- arrêtée, liens et motifs vidés, rencontres à venir effacées, rencontres passées et comptes rendus gardés pour l'élève
-- sous son identifiant devenu orphelin).
create table learning.meeting_series (
    id uuid primary key default gen_random_uuid(),
    learner_id uuid not null,
    teacher_id uuid not null,
    status text not null default 'proposed' check (status in ('proposed', 'active', 'paused', 'stopped')),
    frequency text check (frequency in ('once', 'weekly', 'biweekly', 'monthly')),
    weekday smallint check (weekday between 1 and 7),
    local_time time,
    duration_minutes smallint check (duration_minutes in (30, 45, 60)),
    first_at timestamptz,
    link text check (link is null or (length(link) <= 500 and link like 'https://%')),
    next_sequence integer not null default 0 check (next_sequence >= 0),
    next_date date,
    proposal jsonb check (proposal is null or jsonb_typeof(proposal) = 'object'),
    proposed_by text check (proposed_by in ('learner', 'teacher')),
    proposer_id uuid,
    proposed_at timestamptz,
    proposal_note text check (proposal_note is null or length(proposal_note) <= 500),
    stop_cause text check (stop_cause in ('learner', 'teacher', 'withdrawn', 'teacher_changed', 'account_erased')),
    stop_reason text check (stop_reason is null or length(stop_reason) <= 500),
    pause_reason text check (pause_reason is null or length(pause_reason) <= 500),
    paused_at timestamptz,
    stopped_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    check (status = 'proposed' or status = 'stopped' or frequency is not null),
    check (proposal is null or (proposed_by is not null and proposed_at is not null))
);
create unique index meeting_series_live_idx on learning.meeting_series (learner_id) where status <> 'stopped';
create index meeting_series_teacher_idx on learning.meeting_series (teacher_id) where status <> 'stopped';
create index meeting_series_due_idx on learning.meeting_series (next_date) where status = 'active' and next_date is not null;
revoke all on learning.meeting_series from public, anon, authenticated;

-- Rencontre d'une série (sequence 0 : première rencontre ; puis rencontres régulières numérotées). status : planned
-- (prévue ; passée sans présence notée, elle attend le compte rendu du professeur), cancelled (annulée avant, ou notée
-- annulée après), held (a eu lieu), absent (élève absent). link : lien propre à cette rencontre (sinon celui de la
-- série). moved_from : heure prévue avant un déplacement ; move_reason et cancel_reason : motifs facultatifs (500
-- caractères) ; changed_by : auteur du dernier déplacement ou de l'annulation. report : court compte rendu du
-- professeur (points travaillés, à revoir ; 1 000 caractères au plus), visible de l'élève et du suiveur d'un élève de
-- moins de 15 ans. reminded_day_at, reminded_soon_at : rappels de la veille et des 15 minutes déjà émis (remis à zéro
-- par un déplacement). Sort à l'effacement : voir la série (E pour l'élève ; professeur : à venir E, passées A).
create table learning.meetings (
    id uuid primary key default gen_random_uuid(),
    series_id uuid not null references learning.meeting_series (id) on delete cascade,
    learner_id uuid not null,
    teacher_id uuid not null,
    sequence integer not null check (sequence >= 0),
    starts_at timestamptz not null,
    duration_minutes smallint not null check (duration_minutes in (30, 45, 60)),
    status text not null default 'planned' check (status in ('planned', 'cancelled', 'held', 'absent')),
    link text check (link is null or (length(link) <= 500 and link like 'https://%')),
    moved_from timestamptz,
    move_reason text check (move_reason is null or length(move_reason) <= 500),
    cancel_reason text check (cancel_reason is null or length(cancel_reason) <= 500),
    changed_by uuid,
    report text check (report is null or length(report) <= 1000),
    reported_at timestamptz,
    reported_by uuid,
    reminded_day_at timestamptz,
    reminded_soon_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (series_id, sequence)
);
create index meetings_learner_idx on learning.meetings (learner_id, starts_at);
create index meetings_teacher_idx on learning.meetings (teacher_id, starts_at);
create index meetings_planned_idx on learning.meetings (starts_at) where status = 'planned';
revoke all on learning.meetings from public, anon, authenticated;

-- Sujet « meeting » des événements (série ou rencontre) : propositions, décisions, déplacements, annulations, comptes
-- rendus et rappels, lus par Suivi pour les avis et le journal. Données : identifiants, dates et états, jamais de texte.
alter table learning.outbox_events drop constraint if exists outbox_events_subject_kind_check;
alter table learning.outbox_events add constraint outbox_events_subject_kind_check
    check (subject_kind in ('goal', 'plan_revision', 'session', 'path', 'contract', 'adjustment', 'recommendation',
                            'challenge', 'meeting'));

-- Temps réel (genre meetings) : l'élève et le professeur de la série seulement.
select lingua_realtime.watch('learning.meeting_series', 'changed',
    array['meetings', 'users', 'select array_agg(distinct x) from changed cross join unnest(array[learner_id, teacher_id]) as x']);
select lingua_realtime.watch('learning.meetings', 'changed',
    array['meetings', 'users', 'select array_agg(distinct x) from changed cross join unnest(array[learner_id, teacher_id]) as x']);

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_learning') then
        grant select, insert, update, delete on learning.meeting_series, learning.meetings to lingua_learning;
    end if;
end;
$$;
