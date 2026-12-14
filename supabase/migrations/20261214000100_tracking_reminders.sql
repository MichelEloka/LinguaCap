-- Rappels automatiques (EVO-062) dans Suivi : avis « reminder_* » créés par le traitement périodique (jobs/sync, toutes
-- les 15 minutes) aux heures de Paris : séance du jour ou séances en retard et bilan qui approche pour l'élève (le
-- matin), cartes à réviser (le soir), point du jour du personnel (le matin, du lundi au vendredi).
-- Les avis vont dans tracking.notifications (catégorie « reminder », masquable dans les réglages) ; un identifiant de
-- source tiré du destinataire, du genre et du jour (ou de la séance pour un bilan) empêche tout doublon.
-- tracking.reminder_checks retient les vérifications du jour des rappels qui interrogent un autre service (cartes chez
-- Apprentissage ; corrections, contrats et demandes chez Évaluations, Apprentissage et Identités) : une seule par
-- destinataire, genre et jour, même quand il n'y avait rien à rappeler. Une vérification en échec n'est pas retenue :
-- le passage suivant la refait.
-- Additif : l'ancienne version de Suivi n'écrit ni ne lit cette table.
-- Sort à l'effacement : E (lignes du destinataire supprimées).
-- Droits : SELECT, INSERT, UPDATE, DELETE à lingua_tracking (aussi dans infra/pilot/db-grants.sql, la recette créant
-- les rôles après les migrations).
create table tracking.reminder_checks (
    recipient_id uuid not null,
    kind text not null check (kind in ('cards', 'staff_daily')),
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
