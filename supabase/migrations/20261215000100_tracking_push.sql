-- Notifications push sur l'appareil (EVO-063) dans Suivi : un compte active les notifications d'un appareil (navigateur
-- d'ordinateur, téléphone, application Android) depuis « Mon profil », onglet « Notifications ». L'appareil s'abonne
-- auprès du service push de son navigateur ; Suivi retient l'adresse d'envoi et les clés de chiffrement de l'appareil.
-- Le traitement périodique (jobs/sync, toutes les 15 minutes) envoie, hors de 21 h à 8 h (Paris), les nouveaux avis non
-- lus de la cloche (catégories masquées exclues, rappels compris) et les nouveaux messages non lus, regroupés en une
-- notification par compte et par passage ; le contenu est chiffré pour l'appareil (RFC 8291), le serveur s'identifie
-- par VAPID (RFC 8292, clés dans Secret Manager).
--
-- tracking.push_subscriptions : un abonnement par adresse d'envoi (un appareil change de compte : l'abonnement suit le
-- dernier compte connecté) ; 10 appareils au plus par compte (le plus ancien sort). Adresse limitée par le service aux
-- services push des navigateurs. Supprimé quand le service push répond 404 ou 410, ou après 10 échecs de suite.
-- tracking.push_cursor : ligne unique, instant jusqu'où avis et messages ont été examinés (aucun envoi rétroactif à
-- la mise en service : il part de l'instant de la migration).
-- Additif : l'ancienne version de Suivi n'écrit ni ne lit ces tables.
-- Sort à l'effacement : push_subscriptions E (lignes du compte supprimées) ; push_cursor : aucune donnée personnelle.
-- Droits : SELECT, INSERT, UPDATE, DELETE à lingua_tracking (aussi dans infra/pilot/db-grants.sql, la recette créant
-- les rôles après les migrations).
create table tracking.push_subscriptions (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null,
    endpoint text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1024),
    p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{86,88}={0,2}$'),
    auth text not null check (auth ~ '^[A-Za-z0-9_-]{22,24}={0,2}$'),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    last_success_at timestamptz,
    failures integer not null default 0 check (failures >= 0)
);
create index push_subscriptions_user_idx on tracking.push_subscriptions (user_id, updated_at desc);

create table tracking.push_cursor (
    id integer primary key default 1 check (id = 1),
    pushed_until timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
insert into tracking.push_cursor (id) values (1);

revoke all on tracking.push_subscriptions, tracking.push_cursor from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.push_subscriptions, tracking.push_cursor to lingua_tracking;
    end if;
end;
$$;
