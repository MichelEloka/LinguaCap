-- EVO-070 · Langue maternelle : français ou anglais (langue de l'interface et des traductions de mots).
-- Additif et compatible avec la version précédente d'Identités pendant le déploiement (colonne nullable) : un compte
-- existant garde le français ; un nouveau compte naît sans choix (null) et la question lui est posée à sa première
-- connexion. Modifiable à tout moment par la personne (PUT /me/native-language).
-- Sort à l'effacement d'un compte (A) : remise à null avec le reste du profil.

alter table identity.profiles
    add column native_language text check (native_language is null or native_language in ('fr', 'en'));

update identity.profiles set native_language = 'fr' where native_language is null and status <> 'erased';
