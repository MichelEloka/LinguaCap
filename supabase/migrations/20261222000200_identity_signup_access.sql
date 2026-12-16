-- EVO-095 · Accès immédiat à l'inscription ; EVO-097 · Inscription avec Google.
-- Additif et compatible avec la version précédente d'Identités pendant le déploiement (colonnes neuves à valeur par
-- défaut ; la liste des droits s'élargit seulement, l'ancien service n'écrit jamais « signups.immediate ») :
-- - identity.signup_settings.immediate_access : vrai (défaut, décision du responsable produit du 16/12/2026), une
--   inscription dont l'adresse est vérifiée ouvre aussitôt le compte ; la demande reste « à examiner » et
--   l'administration garde valider, refuser et supprimer. Faux : le compte attend la validation, comme avant.
--   Le réglage vaut pour les élèves et pour les professeurs, et ne change rien aux demandes déjà reçues.
-- - identity.signup_settings.phone_required : la vérification du téléphone (EVO-096) est exigée de chaque compte
--   (faux au départ ; sans effet tant que le service de SMS n'est pas configuré). Réglée par le supra ou le chef
--   administrateur seulement, jamais exigée d'eux.
-- - identity.signup_requests.access_opened_at : date d'ouverture du compte par l'accès immédiat (null : compte ouvert
--   par la validation de l'administration, ou pas encore ouvert).
-- - identity.signup_requests.source : « email » (formulaire et lien d'activation) ou « google » (première connexion
--   avec Google, adresse déjà vérifiée par Google : aucune invitation).
-- - droit « signups.immediate » (régler l'accès immédiat) : supra et chef administrateur par défaut ; un administrateur
--   ne l'a que si l'un d'eux le lui donne (écart gardé dans identity.account_rights).
-- Sort à l'effacement d'un compte : inchangé (signup_requests effacée avec le compte, signup_settings gardée).
-- Aucune table nouvelle : les droits de lingua_identity (select, update sur signup_settings ; signup_requests) valent
-- pour les colonnes ajoutées.

alter table identity.signup_settings
    add column immediate_access boolean not null default true,
    add column phone_required boolean not null default false;

alter table identity.signup_requests
    add column access_opened_at timestamptz,
    add column source text not null default 'email'
        constraint signup_requests_source_check check (source in ('email', 'google'));

alter table identity.account_rights drop constraint account_rights_right_name_check,
    add constraint account_rights_right_name_check check (right_name in (
        'invite', 'invite.revoke', 'accounts.edit', 'accounts.role', 'accounts.disable', 'accounts.delete',
        'signups.decide', 'admins.appoint', 'admins.disable', 'admins.delete', 'rights.manage', 'ads.manage',
        'signups.open', 'signups.immediate'));
