-- Vague 4 · EVO-022 suiveur d'un élève (décisions Q1 = C et Q2 = C) : rôle « follower », élève de moins de 15 ans,
-- majorité déclarée par le suiveur, invitations de suiveur et liens élève ↔ suiveur.
-- Migration additive, compatible avec la version précédente du service Identités pendant le déploiement : contraintes
-- de rôle élargies, colonnes facultatives ou avec valeur par défaut, nouvelle table. L'ancien service ne crée jamais de
-- suiveur et ne lit pas les nouvelles colonnes.
-- Sort à l'effacement d'un compte (EVO-049, contracts/README.md) :
--   follower_links : E (élève ou suiveur supprimé) ;
--   invitations de suiveur qui visent l'élève supprimé (follow_learner_id) : E, sauf si un autre élève s'en sert encore ;
--   profiles.under_15 et profiles.adult_declared_at : A (remis à faux et vidé sur la pierre tombale) ;
--   invitations.under_15 : suit l'invitation (E avec elle).

-- Rôle « Suiveur » : jamais compté dans le personnel (aucune permission, aucun élève, aucun passage vers un autre rôle).
alter table identity.profiles drop constraint profiles_role_check;
alter table identity.profiles add constraint profiles_role_check
    check (role in ('admin', 'teacher', 'learner', 'staff', 'follower'));

-- under_15 : posé par le professeur référent ou l'administration (à l'invitation de l'élève ou dans sa fiche) ; le
-- suiveur qu'ils invitent est alors rattaché sans accord de l'élève et seuls eux le retirent.
-- adult_declared_at : « j'ai 18 ans ou plus », posé au premier accord du suiveur ; aucun lien ne devient actif sans
-- elle (contrôle du service).
alter table identity.profiles
    add column under_15 boolean not null default false,
    add column adult_declared_at timestamptz,
    add constraint profiles_under_15_check check (not under_15 or role = 'learner'),
    add constraint profiles_adult_declared_check check (adult_declared_at is null or role = 'follower');

-- Invitation d'un suiveur : toujours née d'un élève à suivre (le premier élève qui l'a demandée ; d'autres liens
-- peuvent s'y rattacher, par exemple deux enfants qui invitent le même parent). Invitation d'un élève de moins de 15 ans.
alter table identity.invitations drop constraint invitations_role_check;
alter table identity.invitations add constraint invitations_role_check
    check (role in ('admin', 'teacher', 'learner', 'staff', 'follower'));
alter table identity.invitations
    add column follow_learner_id uuid references identity.profiles(id),
    add column under_15 boolean not null default false,
    add constraint invitations_follow_check check ((role = 'follower') = (follow_learner_id is not null)),
    add constraint invitations_under_15_check check (not under_15 or role = 'learner');
create index invitations_follow_learner_idx on identity.invitations (follow_learner_id)
    where follow_learner_id is not null;

-- Lien élève ↔ suiveur.
-- invited : en attente du suiveur (activation de son compte, puis accord avec la déclaration de majorité) ;
-- pending_learner : le suiveur a accepté, l'élève doit donner son accord (suiveur proposé par le professeur ou
-- l'administration, élève de 15 ans ou plus) ; active ; declined, revoked, expired : fin du lien.
-- display_name : nom donné par l'auteur de l'invitation (remplacé à l'affichage par celui du compte du suiveur dès
-- qu'il existe) ; email_hash : empreinte SHA-256 de l'adresse invitée, pour qu'une même adresse ne crée pas deux liens
-- ouverts (l'adresse elle-même reste dans identity.invitations) ; imposed : élève de moins de 15 ans, lien posé par le
-- référent ou l'administration, retiré par eux seuls ; accepted_at : passage à l'état actif.
create table identity.follower_links (
    id uuid primary key default gen_random_uuid(),
    learner_id uuid not null references identity.profiles(id),
    follower_id uuid references identity.profiles(id),
    invitation_id uuid references identity.invitations(id),
    display_name text not null check (length(btrim(display_name)) between 1 and 140),
    email_hash text check (email_hash ~ '^[0-9a-f]{64}$'),
    relation text not null check (relation in ('parent', 'tutor', 'other')),
    status text not null default 'invited'
        check (status in ('invited', 'pending_learner', 'active', 'declined', 'revoked', 'expired')),
    invited_by uuid not null,
    invited_by_role text not null check (invited_by_role in ('learner', 'teacher', 'admin')),
    imposed boolean not null default false,
    created_at timestamptz not null default now(),
    expires_at timestamptz,
    accepted_at timestamptz,
    ended_at timestamptz,
    ended_by uuid,
    ended_reason text check (ended_reason in ('learner', 'follower', 'staff', 'expired', 'erasure')),
    check (status <> 'active' or (follower_id is not null and accepted_at is not null)),
    check (status <> 'pending_learner' or follower_id is not null),
    check (not imposed or invited_by_role in ('teacher', 'admin')),
    check (follower_id is null or follower_id <> learner_id),
    check ((status in ('declined', 'revoked', 'expired')) = (ended_at is not null)),
    check (status not in ('invited', 'pending_learner') or expires_at is not null)
);
-- Un seul lien ouvert par élève et par suiveur (ou par invitation tant que le compte n'existe pas), et par adresse.
create unique index follower_links_open_idx on identity.follower_links (learner_id, coalesce(follower_id, invitation_id))
    where status in ('invited', 'pending_learner', 'active');
create unique index follower_links_open_email_idx on identity.follower_links (learner_id, email_hash)
    where status in ('invited', 'pending_learner', 'active') and email_hash is not null;
create index follower_links_learner_idx on identity.follower_links (learner_id, created_at desc);
create index follower_links_follower_idx on identity.follower_links (follower_id, created_at desc)
    where follower_id is not null;
create index follower_links_invitation_idx on identity.follower_links (invitation_id) where invitation_id is not null;
create index follower_links_expiry_idx on identity.follower_links (expires_at)
    where status in ('invited', 'pending_learner');
-- Débit des invitations (5 par jour et par auteur).
create index follower_links_inviter_idx on identity.follower_links (invited_by, created_at);

revoke all on identity.follower_links from public, anon, authenticated;

do $$
begin
    if exists (select 1 from pg_roles where rolname = 'lingua_identity') then
        grant select, insert, update, delete on identity.follower_links to lingua_identity;
    end if;
end;
$$;
