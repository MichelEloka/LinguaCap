-- EVO-108 à EVO-111 · certificats LinguaKarl délivrés à la réussite d'un examen de passage (décisions du 16/12/2026).
--
-- À la correction d'un examen de passage validé (règle « passage », niveaux A1 à B2), Évaluations demande le certificat
-- LinguaKarl du niveau à Identités (POST /v1/internal/identity/certificates, rejouable : une tentative donne un seul
-- certificat). Le certificat lui-même vit chez Identités (identity.language_certificates) ; exam_certificates garde
-- seulement le code reçu, accusé de réception de la délivrance : une tentative validée sans ligne (Identités indisponible
-- à la correction) redemande son certificat à la lecture suivante, sans jamais annuler la correction.
-- Le code est servi avec la tentative (ExamView.certificateCode, ExamSummary.certificateCode) et dans l'export.
--
-- Sort à l'effacement d'un compte (EVO-049, contracts/README.md) : E, lignes de l'élève supprimées par
-- POST /v1/internal/assessments/erasure (le certificat est effacé avec le compte chez Identités ; la tentative, elle,
-- garde son sort A) ; supprimées aussi avec leur tentative (on delete cascade).
-- Additif : nouvelle table ; l'ancien service Évaluations ne la lit pas. Droits : SELECT, INSERT, DELETE à
-- lingua_assessment (aussi dans infra/pilot/db-grants.sql : la recette crée les rôles après les migrations).

create table assessment.exam_certificates (
    attempt_id uuid primary key references assessment.exam_attempts (id) on delete cascade,
    learner_id uuid not null,
    code text not null constraint exam_certificates_code_check
        check (code ~ '^LK-(A1|A2|B1|B2)-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{4}$'),
    issued_at timestamptz not null default now()
);
create index exam_certificates_learner_idx on assessment.exam_certificates (learner_id);
revoke all on assessment.exam_certificates from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_assessment') then
        grant select, insert, delete on assessment.exam_certificates to lingua_assessment;
    end if;
end;
$$;
