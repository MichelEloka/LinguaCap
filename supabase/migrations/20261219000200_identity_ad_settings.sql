-- EVO-085 · Réglage général des publicités, par le supra ou le chef administrateur.
-- Additif et compatible avec la version précédente d'Identités pendant le déploiement (table neuve) :
-- - identity.ad_settings : une seule ligne ; enabled coupe ou rétablit les annonces de toute la plateforme ;
--   disabled_placements liste les emplacements coupés (accueil, bibliothèque, après une séance ou un module, résultats
--   d'examens, cartes) ; vide, tous sont actifs. Le réglage par compte (identity.profiles.ads_enabled) s'y ajoute.
-- - droit « ads.manage » (régler les publicités) : supra et chef administrateur par défaut ; un administrateur ne l'a
--   que si l'un d'eux le lui donne (écart gardé dans identity.account_rights, dont la liste des droits s'élargit).
-- Aucune donnée personnelle : updated_by garde l'auteur du dernier changement, l'historique est dans outbox_events.

create table identity.ad_settings (
    singleton boolean primary key default true constraint ad_settings_singleton_check check (singleton),
    enabled boolean not null default true,
    disabled_placements text[] not null default '{}'
        constraint ad_settings_placements_check
        check (disabled_placements <@ array['accueil', 'bibliotheque', 'module', 'examens', 'cartes']::text[]),
    updated_by uuid references identity.profiles (id) on delete set null,
    updated_at timestamptz
);
insert into identity.ad_settings default values;
revoke all on identity.ad_settings from public, anon, authenticated;

alter table identity.account_rights drop constraint account_rights_right_name_check,
    add constraint account_rights_right_name_check check (right_name in (
        'invite', 'invite.revoke', 'accounts.edit', 'accounts.role', 'accounts.disable', 'accounts.delete',
        'signups.decide', 'admins.appoint', 'admins.disable', 'admins.delete', 'rights.manage', 'ads.manage'));

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_identity') then
        grant select, update on identity.ad_settings to lingua_identity;
    end if;
end $$;
