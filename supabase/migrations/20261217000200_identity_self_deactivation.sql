-- EVO-071 · Désactivation de son propre compte.
-- Additif et compatible avec la version précédente d'Identités pendant le déploiement (colonne facultative) :
-- identity.profiles.self_deactivated_at : date à laquelle la personne a elle-même désactivé son compte (statut
-- « disabled »). Elle le réactive en se reconnectant ; tant qu'il est désactivé, personne ne le voit. Null pour un compte
-- actif et pour un compte désactivé par l'administration, qui seule peut alors le réactiver.
-- Remise à null par toute décision de l'administration sur le statut, par la réactivation et par l'effacement (A).

alter table identity.profiles
    add column self_deactivated_at timestamptz;
