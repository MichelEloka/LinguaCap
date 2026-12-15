-- EVO-066 · Série de jours prévus tenus d'affilée (flammes) et félicitations aux paliers.
-- La série se calcule à la lecture depuis learning.sessions (jour prévu, fin, remplacement) : aucune colonne nouvelle.
-- Seules les félicitations déjà montrées sont gardées : une fois par palier et par série (started_on : premier jour de la
-- série en cours), sur tous les appareils de l'élève.
-- Effacement (RGPD) : lignes de l'élève supprimées avec ses séances (LearningErasure).
-- Droits : SELECT, INSERT, DELETE à lingua_learning (aussi dans infra/pilot/db-grants.sql).

create table learning.streak_celebrations (
    learner_id uuid not null,
    started_on date not null,
    milestone integer not null check (milestone between 3 and 10000),
    celebrated_at timestamptz not null default now(),
    primary key (learner_id, started_on, milestone)
);
revoke all on learning.streak_celebrations from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_learning') then
        grant select, insert, delete on learning.streak_celebrations to lingua_learning;
    end if;
end;
$$;
