-- Examens blancs complets d'entraînement (EVO-018) et formats des certificats (EVO-020) · banque d'examens blancs : un
-- genre de version « mock » dont les sujets vivent, comme ceux des examens de passage, dans catalogue.exam_variants
-- (aucun module, aucune activité, aucune leçon : préfixe -m « jamais de leçon »). Ni la bibliothèque, ni les leçons, ni
-- GET /v1/tracks, ni /languages, ni l'espace exercices ne servent un sujet blanc ; seules des routes internes du
-- catalogue le servent, à Évaluations (définition avec corrigé, figée dans la tentative) et à Apprentissage (durées,
-- sans contenu). Une version « mock » par niveau regroupe tous les formats du niveau (Goethe, telc, ÖSD).
-- Chaque sujet blanc porte son descripteur de format {family, id, label, summary?, prepares, order, skills, scoring,
-- oral, mention} ; il reste nul pour les sujets de passage. Contrôle détaillé dans le service (VersionDocument) ; la
-- base borne la forme et la taille.
-- Additif : la version précédente du service ne crée aucune version « mock » et ne lit pas la colonne. Les déclencheurs
-- de gel des sujets s'appliquent : un sujet publié (format compris) ne change plus.
-- Droits : catalogue.exam_variants est déjà ouverte à lingua_catalogue (SELECT, INSERT, UPDATE, DELETE) ; aucun droit
-- nouveau.
-- Effacement d'un compte (EVO-049) : aucune donnée personnelle (contenu du catalogue) ; sort G.

alter table catalogue.track_versions
    drop constraint track_versions_kind_check,
    add constraint track_versions_kind_check check (kind in ('course', 'practice', 'certification', 'exam', 'mock'));

alter table catalogue.exam_variants
    add column format jsonb
        constraint exam_variants_format_check
            check (format is null or (jsonb_typeof(format) = 'object' and octet_length(format::text) <= 4096));
