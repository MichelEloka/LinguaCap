-- EVO-092 · Ouverture des inscriptions par rôle, par l'administration.
-- Additif et compatible avec la version précédente d'Identités pendant le déploiement (table neuve ; la liste des droits
-- s'élargit seulement, l'ancien service n'écrit jamais « signups.open ») :
-- - identity.signup_settings : une seule ligne ; learner_open et teacher_open ouvrent ou ferment, chacun de son côté,
--   les demandes d'inscription publique des élèves et des professeurs (les deux ouverts au départ). SIGNUP_OPEN reste
--   l'interrupteur général : fermé, aucune demande n'est reçue quel que soit ce réglage. Fermer un rôle refuse ses
--   nouvelles demandes (409) ; celles déjà reçues restent à valider ou refuser.
-- - droit « signups.open » (ouvrir ou fermer les inscriptions) : supra et chef administrateur par défaut ; un
--   administrateur ne l'a que si l'un d'eux le lui donne (écart gardé dans identity.account_rights, dont la liste des
--   droits s'élargit).
-- Sort à l'effacement d'un compte : identity.signup_settings gardée (G) ; aucune donnée personnelle, updated_by garde
-- seulement l'identifiant de l'auteur du dernier changement (pierre tombale après l'effacement, null si le profil
-- disparaît) ; l'historique est dans outbox_events (identity.signup_settings_changed).
-- Droits de lingua_identity aussi dans infra/pilot/db-grants.sql (la recette crée les rôles après les migrations).

create table identity.signup_settings (
    singleton boolean primary key default true constraint signup_settings_singleton_check check (singleton),
    learner_open boolean not null default true,
    teacher_open boolean not null default true,
    updated_by uuid references identity.profiles (id) on delete set null,
    updated_at timestamptz
);
insert into identity.signup_settings default values;
revoke all on identity.signup_settings from public, anon, authenticated;

alter table identity.account_rights drop constraint account_rights_right_name_check,
    add constraint account_rights_right_name_check check (right_name in (
        'invite', 'invite.revoke', 'accounts.edit', 'accounts.role', 'accounts.disable', 'accounts.delete',
        'signups.decide', 'admins.appoint', 'admins.disable', 'admins.delete', 'rights.manage', 'ads.manage',
        'signups.open'));

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_identity') then
        grant select, update on identity.signup_settings to lingua_identity;
    end if;
end $$;
