-- EVO-119 · Aide contextuelle. De temps en temps, une bulle montre où se trouve une fonctionnalité et à quoi elle sert ;
-- deux choix : « Revoir l'aide plus tard » (elle revient dans quelques jours) et « Je maîtrise déjà : ne plus revoir ».
-- Les choix sont gardés par compte (valables sur tous les appareils) ; la fréquence (une bulle par jour au plus) est
-- tenue par chaque appareil. Le catalogue des aides est celui de l'interface : le serveur ne garde que l'identifiant.
--
-- - tracking.help_settings : réglage du compte (aide activée ou coupée depuis le profil), date du dernier « Revoir toutes
--   les aides » ; absence de ligne : aide activée ;
-- - tracking.help_choices : choix du compte pour une aide (later : revoir à partir de until ; mastered : ne plus revoir).
-- Additif (tables nouvelles seulement). Sort à l'effacement d'un compte : lignes supprimées (E) ; export : réglage et
-- choix. Droits : SELECT, INSERT, UPDATE, DELETE à lingua_tracking (aussi dans infra/pilot/db-grants.sql).
create table tracking.help_settings (
    user_id uuid primary key,
    enabled boolean not null default true,
    reset_at timestamptz,
    updated_at timestamptz not null default now()
);

create table tracking.help_choices (
    user_id uuid not null,
    tip_id text not null check (length(tip_id) <= 60 and tip_id ~ '^[a-z][a-z0-9]*(-[a-z0-9]+)*$'),
    choice text not null check (choice in ('later', 'mastered')),
    until timestamptz,
    updated_at timestamptz not null default now(),
    primary key (user_id, tip_id),
    check ((choice = 'later') = (until is not null))
);

revoke all on tracking.help_settings, tracking.help_choices from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.help_settings, tracking.help_choices to lingua_tracking;
    end if;
end;
$$;
