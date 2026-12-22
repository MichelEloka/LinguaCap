-- EVO-128 · Langue des consignes choisie par l'élève : réglage général du profil et choix mémorisé par cours (module),
-- sur tous ses appareils.
--   scope = ''              réglage général : auto (selon le niveau : A1 en français, A2 et plus en allemand), de ou fr ;
--   scope = <module>        choix fait au début d'un cours (identifiant du module, a1-hallo) ou d'un examen
--                           (exam-<niveau>, mock-<niveau>) : de ou fr. Revenir au réglage général supprime la ligne.
-- Effacement (RGPD) : lignes de l'élève supprimées (LearningErasure) et reprises dans l'export de ses données.
-- Droits : SELECT, INSERT, UPDATE, DELETE à lingua_learning (aussi dans infra/pilot/db-grants.sql).

create table learning.instruction_languages (
    learner_id uuid not null,
    scope text not null check (scope = '' or (char_length(scope) <= 80 and scope ~ '^[a-z0-9]+(-[a-z0-9]+)*$')),
    language text not null check (language in ('auto', 'de', 'fr') and (scope = '' or language <> 'auto')),
    updated_at timestamptz not null default now(),
    primary key (learner_id, scope)
);
revoke all on learning.instruction_languages from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_learning') then
        grant select, insert, update, delete on learning.instruction_languages to lingua_learning;
    end if;
end;
$$;
