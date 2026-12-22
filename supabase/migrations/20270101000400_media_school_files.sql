-- EVO-126 · Fichiers des ressources partagées d'une école (Médias), plan .travail/plan-classes-jeux.md §2.1 et §2.3.
-- Additif et compatible avec la version précédente de Médias (colonne facultative).
-- - media.teacher_files.school_id : école de la ressource qui cite le fichier, posée par Apprentissage au partage, à la
--   création et à la modification d'une ressource d'école (route interne POST /v1/internal/media/resource-files/school),
--   retirée au retrait du partage ; null : fichier d'une ressource personnelle.
-- Sort à l'effacement d'un compte (route interne /v1/internal/media/erasure) : un fichier d'une ressource d'école n'est
-- plus effacé avec son auteur (**G** : owner_id reste un identifiant, le fichier reste lisible par les professeurs de
-- l'école) ; les autres fichiers du compte restent effacés (E). Droits existants (aucune table nouvelle).

alter table media.teacher_files add column school_id uuid;
create index teacher_files_school_idx on media.teacher_files (school_id) where school_id is not null;
