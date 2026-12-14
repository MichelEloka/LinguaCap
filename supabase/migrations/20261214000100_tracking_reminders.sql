-- Rappels automatiques (EVO-062, complétés par EVO-064) dans Suivi : avis « reminder_* » créés par le traitement
-- périodique (jobs/sync, toutes les 15 minutes) aux heures de Paris. Élève, en journée : séance du jour ou séances en
-- retard, bilan qui approche, relances d'inactivité (3, 7, 14, 30 jours), accueil pas terminé, fin de pause, message
-- non lu, bilan de la semaine (lundi) ; le soir : cartes à réviser, contrat à signer. Professeur : élève passé en
-- alerte, fiche d'annuaire absente (lundi). Personnel : point du jour (le matin, du lundi au vendredi).
-- Les avis vont dans tracking.notifications (catégorie « reminder », masquable dans les réglages) ; un identifiant de
-- source tiré du destinataire, du genre et du jour (ou de la séance pour un bilan) empêche tout doublon.
-- tracking.reminder_checks retient les vérifications du jour des rappels qui interrogent un autre service (soir de
-- l'élève chez Apprentissage ; corrections, contrats et demandes chez Évaluations, Apprentissage et Identités ; fiche
-- d'annuaire chez Identités) : une seule par destinataire, genre et jour, même quand il n'y avait rien à rappeler. Une vérification en échec n'est pas retenue :
-- le passage suivant la refait.
-- Additif : l'ancienne version de Suivi n'écrit ni ne lit cette table.
-- Sort à l'effacement : E (lignes du destinataire supprimées).
-- Droits : SELECT, INSERT, UPDATE, DELETE à lingua_tracking (aussi dans infra/pilot/db-grants.sql, la recette créant
-- les rôles après les migrations).
create table tracking.reminder_checks (
    recipient_id uuid not null,
    kind text not null check (kind ~ '^[a-z_]{3,40}$'),
    day date not null,
    sent boolean not null default false,
    checked_at timestamptz not null default now(),
    primary key (recipient_id, kind, day)
);

revoke all on tracking.reminder_checks from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_tracking') then
        grant select, insert, update, delete on tracking.reminder_checks to lingua_tracking;
    end if;
end;
$$;
