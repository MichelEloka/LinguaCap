-- Examens de passage de niveau (EVO-017) · banque de sujets scellés : un genre de version « exam » dont les sujets
-- (variantes) vivent hors des activités, dans catalogue.exam_variants. Une version « exam » n'a ni module, ni activité,
-- ni leçon, ni diagnostic, ni évaluation : aucune route de bibliothèque, de leçon, de corrigé, de mission, de question,
-- d'espace exercices ni GET /v1/tracks ne peut donc servir un sujet. Seules deux routes internes du catalogue le servent,
-- à Évaluations (tirage et définition avec corrigé) et à Apprentissage (durées, sans contenu).
-- Additif : la version précédente du service ne crée aucune version « exam » et n'interroge pas la nouvelle table. Les
-- déclencheurs de gel s'appliquent aux sujets comme aux modules : un sujet publié ne change plus.
-- Droits : SELECT, INSERT, UPDATE, DELETE à lingua_catalogue sur la nouvelle table (comme version_assessments) ; à
-- reporter dans infra/pilot/db-grants.sql (lot S0).
-- Effacement d'un compte (EVO-049) : aucune donnée personnelle (contenu du catalogue) ; sort G pour la table.

alter table catalogue.track_versions
    drop constraint track_versions_kind_check,
    add constraint track_versions_kind_check check (kind in ('course', 'practice', 'certification', 'exam'));

-- Sujet d'une banque : numéro stable (un numéro publié ne change jamais de contenu, un sujet renouvelé prend un nouveau
-- numéro), épreuves [{section, label, minutes, maxPoints, passPercent, strategies}] et parties d'évaluation rattachées
-- à leur épreuve [{id, section, teil, maxPoints, competence, mode, title, instructions, questions, criteria, placements}],
-- corrigés compris. Contraintes nommées (règle de 20261130000200).
create table catalogue.exam_variants (
    version_id uuid not null references catalogue.track_versions(id),
    number integer not null constraint exam_variants_number_check check (number between 1 and 99),
    title text not null constraint exam_variants_title_check check (length(title) between 1 and 120),
    description text not null default '' constraint exam_variants_description_check check (length(description) <= 2000),
    sections jsonb not null constraint exam_variants_sections_check
        check (jsonb_typeof(sections) = 'array' and jsonb_array_length(sections) <= 4),
    parts jsonb not null constraint exam_variants_parts_check
        check (jsonb_typeof(parts) = 'array' and jsonb_array_length(parts) <= 20 and octet_length(parts::text) <= 1048576),
    primary key (version_id, number)
);
revoke all on catalogue.exam_variants from public, anon, authenticated;
create trigger exam_variants_frozen before insert or update or delete on catalogue.exam_variants
    for each row execute function catalogue.ensure_version_editable();

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_catalogue') then
        grant select, insert, update, delete on catalogue.exam_variants to lingua_catalogue;
    end if;
end;
$$;
