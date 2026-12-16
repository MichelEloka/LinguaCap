-- EVO-102 · mineurs et suiveurs (décisions du 16/12/2026).
--
-- Un élève de moins de 15 ans doit avoir un suiveur qui a accepté le lien (lien « active ») : sans lui au bout de
-- 30 jours, son compte est supprimé entièrement par le moteur d'effacement (demande « system »). L'accès n'est jamais
-- bloqué. follower_deadline_at porte l'échéance ; deux déclencheurs la tiennent à jour quel que soit le chemin :
--   - profil : under_15 posé sans lien actif → maintenant + 30 jours ; under_15 retiré (ou compte effacé) → aucune ;
--   - liens : un lien actif efface l'échéance ; la fin du dernier lien actif d'un élève de moins de 15 ans ouvre une
--     nouvelle échéance de 30 jours.
-- Comptes de moins de 15 ans existants sans suiveur accepté : 30 jours à partir de cette migration.
--
-- Rappels du compte à rebours (traitement quotidien d'Identités) : minor_reminders garde chaque rappel envoyé, pour
-- qu'un traitement rejoué n'en renvoie aucun.
--
-- Pièce d'identité d'un suiveur, facultative : le fichier vit dans l'espace privé de Médias
-- (media.identity_documents, migration suivante) ; identity_checks en garde la décision de l'administration. Le
-- fichier est effacé dès la décision, au retrait ou à 30 jours sans décision (file_erased_at) ; seule la trace
-- « identité vérifiée le …, par … » (ou refusée, avec son motif) demeure.
--
-- Sort à l'effacement d'un compte (EVO-049, contracts/README.md) :
--   profiles.follower_deadline_at : A (vidée avec under_15 sur la pierre tombale) ;
--   minor_reminders : E (élève supprimé ; rappels d'une invitation supprimée avec elle) ;
--   identity_checks : E (suiveur supprimé, fichier effacé par Médias et Identités) ; decided_by : A (vidé quand
--   l'administrateur auteur de la décision est supprimé, la décision reste).
-- Migration additive : colonne facultative, contraintes élargies, nouvelles tables ; l'ancien service Identités ne les
-- lit pas.

alter table identity.profiles
    add column follower_deadline_at timestamptz,
    add constraint profiles_follower_deadline_check check (follower_deadline_at is null or under_15);
create index profiles_follower_deadline_idx on identity.profiles (follower_deadline_at)
    where follower_deadline_at is not null;

-- Profil : l'échéance naît avec under_15 (sans lien actif) et disparaît avec lui ou avec l'effacement du compte.
create function identity.minor_deadline_profile()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if not new.under_15 or new.status = 'erased' then
        new.follower_deadline_at := null;
    elsif new.follower_deadline_at is null and (tg_op = 'INSERT' or not old.under_15)
            and not exists (select 1 from identity.follower_links link
                            where link.learner_id = new.id and link.status = 'active') then
        new.follower_deadline_at := now() + interval '30 days';
    end if;
    return new;
end;
$$;
create trigger profiles_minor_deadline
    before insert or update of under_15, status on identity.profiles
    for each row execute function identity.minor_deadline_profile();

-- Liens : un lien actif efface l'échéance ; sans lien actif, l'échéance en cours est gardée ou une nouvelle commence.
create function identity.minor_deadline_links()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
    learner uuid := case when tg_op = 'DELETE' then old.learner_id else new.learner_id end;
begin
    update identity.profiles profile
    set follower_deadline_at = case
            when exists (select 1 from identity.follower_links link
                         where link.learner_id = learner and link.status = 'active') then null
            else coalesce(profile.follower_deadline_at, now() + interval '30 days')
        end
    where profile.id = learner and profile.under_15 and profile.status <> 'erased';
    return null;
end;
$$;
create trigger follower_links_minor_deadline
    after insert or update of status or delete on identity.follower_links
    for each row execute function identity.minor_deadline_links();

revoke all on function identity.minor_deadline_profile() from public;
revoke all on function identity.minor_deadline_links() from public;

update identity.profiles profile
set follower_deadline_at = now() + interval '30 days'
where profile.under_15 and profile.status <> 'erased' and profile.follower_deadline_at is null
      and not exists (select 1 from identity.follower_links link
                      where link.learner_id = profile.id and link.status = 'active');

-- Suppression demandée par le système (élève de moins de 15 ans sans suiveur accepté) : requested_by vaut alors
-- l'identifiant nul 00000000-0000-0000-0000-000000000000 (aucun compte).
alter table identity.account_deletions drop constraint account_deletions_requested_by_role_check,
    add constraint account_deletions_requested_by_role_check check (requested_by_role in ('self', 'admin', 'system'));

-- Rappels envoyés : jour J+n (J0 = début de l'échéance) d'une échéance donnée ; audience learner (élève et professeur
-- référent : avis et courriels) ou parent (relance d'une invitation de suivi pas encore acceptée).
create table identity.minor_reminders (
    id bigint generated always as identity primary key,
    learner_id uuid not null references identity.profiles(id),
    deadline_at timestamptz not null,
    day smallint not null check (day between 0 and 30),
    audience text not null check (audience in ('learner', 'parent')),
    invitation_id uuid references identity.invitations(id),
    sent_at timestamptz not null default now(),
    check ((audience = 'parent') = (invitation_id is not null))
);
create unique index minor_reminders_once_idx on identity.minor_reminders
    (learner_id, deadline_at, day, audience, coalesce(invitation_id, '00000000-0000-0000-0000-000000000000'::uuid));
-- Une relance par jour au plus pour une même invitation (deux enfants peuvent inviter le même parent).
create index minor_reminders_invitation_idx on identity.minor_reminders (invitation_id, sent_at)
    where invitation_id is not null;
revoke all on identity.minor_reminders from public, anon, authenticated;

-- Vérification de la pièce d'identité d'un suiveur.
-- pending : à vérifier (fichier dans l'espace privé de Médias) ; verified, refused : décision de l'administration ;
-- withdrawn : retirée par le suiveur avant la décision ; expired : 30 jours sans décision. document_id : pièce chez
-- Médias ; file_erased_at : fichier effacé de Storage (dès la clôture, rattrapé par le traitement quotidien).
create table identity.identity_checks (
    id uuid primary key default gen_random_uuid(),
    follower_id uuid not null references identity.profiles(id),
    document_id uuid not null unique,
    mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'application/pdf')),
    status text not null default 'pending' check (status in ('pending', 'verified', 'refused', 'withdrawn', 'expired')),
    submitted_at timestamptz not null default now(),
    expires_at timestamptz not null,
    decided_at timestamptz,
    decided_by uuid,
    refusal_reason text check (refusal_reason is null or length(btrim(refusal_reason)) between 1 and 500),
    file_erased_at timestamptz,
    check ((status = 'pending') = (decided_at is null)),
    check ((status = 'refused') = (refusal_reason is not null)),
    check (status = 'pending' or status = 'verified' or status = 'refused' or decided_by is null)
);
-- Une seule pièce à vérifier par suiveur.
create unique index identity_checks_pending_idx on identity.identity_checks (follower_id) where status = 'pending';
create index identity_checks_follower_idx on identity.identity_checks (follower_id, submitted_at desc);
create index identity_checks_queue_idx on identity.identity_checks (submitted_at) where status = 'pending';
create index identity_checks_erase_idx on identity.identity_checks (decided_at)
    where status <> 'pending' and file_erased_at is null;
create index identity_checks_decider_idx on identity.identity_checks (decided_by) where decided_by is not null;
revoke all on identity.identity_checks from public, anon, authenticated;

-- Droit délégable « identities.verify » : vérifier les pièces d'identité des suiveurs.
alter table identity.account_rights drop constraint account_rights_right_name_check,
    add constraint account_rights_right_name_check check (right_name in (
        'invite', 'invite.revoke', 'accounts.edit', 'accounts.role', 'accounts.disable', 'accounts.delete',
        'signups.decide', 'admins.appoint', 'admins.disable', 'admins.delete', 'rights.manage', 'ads.manage',
        'signups.open', 'signups.immediate', 'schools.manage', 'identities.verify'));

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_identity') then
        grant select, insert, delete on identity.minor_reminders to lingua_identity;
        grant select, insert, update, delete on identity.identity_checks to lingua_identity;
    end if;
end;
$$;
