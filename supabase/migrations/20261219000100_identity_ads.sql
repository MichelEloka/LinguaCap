-- EVO-085 · Publicités : activées par défaut sur chaque compte, réglées compte par compte par le supra administrateur
-- ou le chef administrateur (PUT /admin/users/{id}/ads). Le supra et le chef administrateur ne voient jamais de
-- publicité, quelle que soit la colonne. Additif et compatible avec la version précédente d'Identités pendant le
-- déploiement (valeur par défaut). Colonne d'identity.profiles, déjà modifiable par Identités : aucun droit nouveau.
-- Sort à l'effacement d'un compte (A) : la colonne reste à sa valeur, sans donnée personnelle.

alter table identity.profiles
    add column ads_enabled boolean not null default true;
