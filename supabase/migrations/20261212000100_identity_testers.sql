-- EVO-058 · Testeurs et comptes de test.
-- Additif et compatible avec la version précédente d'Identités pendant le déploiement (colonnes avec valeur par défaut) :
-- - identity.profiles.tester : compte testeur (espace « Tests » : verdict sur chaque fonctionnalité de son profil, idées
--   d'amélioration, avis sur les modules de cours), marqué par l'administration ou hérité d'une invitation de testeur ;
--   indépendant du rôle (un administrateur peut être testeur) ; tester_since : date du marquage ;
-- - identity.profiles.test_account : compte de test, créé par l'invitation d'un testeur (lui-même testeur) ; masqué des
--   vrais comptes (annuaire des professeurs) et compté à part dans les indicateurs de l'administration ;
-- - identity.invitations.test_account : l'invitation d'un testeur crée un compte de test (un administrateur testeur
--   peut décocher « Compte de test » pour inviter un vrai compte).
-- Sort à l'effacement d'un compte : tester et tester_since remis à zéro sur la pierre tombale (A) ; test_account gardé
-- (G, sans donnée personnelle : il sépare les chiffres) ; invitations : sort inchangé.

alter table identity.profiles
    add column tester boolean not null default false,
    add column tester_since timestamptz,
    add column test_account boolean not null default false,
    add constraint profiles_tester_since_check check (tester = (tester_since is not null));
alter table identity.invitations add column test_account boolean not null default false;

-- Testeurs (liste de l'administration) et comptes de test (annuaire, indicateurs).
create index profiles_tester_idx on identity.profiles (id) where tester;
create index profiles_test_account_idx on identity.profiles (id) where test_account;
