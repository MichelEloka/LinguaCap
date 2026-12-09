-- Espace exercices (EVO-045) · genre des versions de parcours : cours (course), banque d'entraînement (practice) et
-- modèles d'épreuves au format des certifications (certification). Une banque réutilise l'édition, le contrôle, la
-- publication avec médias, l'import, la lecture sans corrigé et la correction des cours, sans jamais être proposée comme
-- un cours : GET /v1/tracks, GET /v1/languages, GET /v1/public/languages et le statut « publié » d'un niveau ne lisent que
-- les cours (catalogue, AuthoringStore et TrackResource).
-- Additif : les versions existantes deviennent des cours (valeur par défaut) ; la version précédente du service ignore
-- les nouvelles colonnes. Les déclencheurs de gel (modules_frozen, activities_frozen) sont des déclencheurs de ligne : un
-- ALTER TABLE ne les déclenche pas, les versions publiées restent intactes, et les colonnes ajoutées sont gelées avec la
-- version comme les autres.
-- Droits : colonnes ajoutées à des tables déjà ouvertes à lingua_catalogue ; aucun droit nouveau.

alter table catalogue.track_versions
    add column kind text not null default 'course'
        constraint track_versions_kind_check check (kind in ('course', 'practice', 'certification'));

-- Une version publiée par niveau et par genre : publier une banque ne retire jamais le cours du niveau.
drop index catalogue.track_versions_one_published_idx;
create unique index track_versions_one_published_idx on catalogue.track_versions (level_id, kind) where status = 'published';

-- Numérotation propre à chaque genre : les leçons d'une banque portent leur préfixe (<niveau>-x<n>-, <niveau>-c<n>-),
-- distinct de celui des cours (<niveau>-v<n>-).
alter table catalogue.track_versions
    drop constraint track_versions_level_id_number_key,
    add constraint track_versions_level_kind_number_key unique (level_id, kind, number);

-- Le genre est fixé à la création du brouillon : une banque ne devient jamais un cours (ni l'inverse).
create function catalogue.ensure_version_kind_fixed() returns trigger
    language plpgsql
    set search_path = ''
as $$
begin
    if new.kind is distinct from old.kind then
        raise exception 'Le genre d’une version (cours, entraînement, certification) ne change pas : créez un nouveau brouillon.';
    end if;
    return new;
end;
$$;

create trigger track_versions_kind_fixed before update of kind on catalogue.track_versions
    for each row execute function catalogue.ensure_version_kind_fixed();

-- Métadonnées d'entraînement. Module : {skill} d'une banque (vocabulaire, grammaire, lecture, ecoute, prononciation,
-- ecrit, oral), ou {skill: "certification", model, passPercent, sections: [{section, label, minutes, maxPoints,
-- passPercent, strategies}]} d'un modèle d'épreuves. Activité : {tags, difficulty, section?, teil?, maxPoints?}. Null
-- pour un cours. Contraintes nommées (règle de 20261130000200 : aucun nom généré ne doit en masquer un autre).
alter table catalogue.modules
    add column practice jsonb constraint modules_practice_object_check
        check (practice is null or jsonb_typeof(practice) = 'object' and octet_length(practice::text) <= 16384);
alter table catalogue.activities
    add column practice jsonb constraint activities_practice_object_check
        check (practice is null or jsonb_typeof(practice) = 'object' and octet_length(practice::text) <= 2048);
