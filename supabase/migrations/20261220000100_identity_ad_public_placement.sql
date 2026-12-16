-- EVO-090 · Publicités discrètes sur les fiches gratuites « Apprendre l'allemand » (pages publiques, visiteurs sans
-- compte) : nouvel emplacement « fiches », réglable comme les autres par qui a le droit « Régler les publicités ».
-- Additif et compatible avec la version précédente d'Identités pendant le déploiement : la contrainte s'élargit
-- seulement (l'ancien service n'écrit jamais « fiches »). Aucune donnée personnelle, aucun droit nouveau
-- (identity.ad_settings est déjà lue et modifiée par Identités).

alter table identity.ad_settings drop constraint ad_settings_placements_check,
    add constraint ad_settings_placements_check
        check (disabled_placements <@ array['accueil', 'bibliotheque', 'module', 'examens', 'cartes', 'fiches']::text[]);
